"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import {
	fetchNotifications,
	markNotificationRead,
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
	Store,
	Check,
	Clock,
	ArrowRight,
	ExternalLink,
	Filter,
	Sparkles,
	PackageCheck,
	Plus,
	ShoppingCart,
	Copy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";

interface LiveStockAlert {
	id: string;
	productId: string;
	productName: string;
	sku: string;
	bikeModel: string;
	branchId: string;
	branchName: string;
	branchShortName: string;
	stockQuantity: number;
	lowStockThreshold: number;
	costPrice: number;
	unit: string;
}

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

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
	{
		id: "NOTIF-101",
		title: "Critical Low Stock: Crown CD70 Piston Kit",
		description: "Only 8 kits remaining in Saddar Branch. Threshold is 15. Reorder suggested for peak weekend sales.",
		type: "stock",
		time: "12m ago",
		timestamp: "Today, 03:45 PM",
		branch: "Saddar (Main)",
		read: false,
		urgent: true,
		actionUrl: "/dashboard/products",
		actionLabel: "Restock Part",
	},
	{
		id: "NOTIF-102",
		title: "New Wholesale Order Received (#SA-64276)",
		description: "Dealer Afraz (Karachi) created order for Rs. 1,762 (5 spare part items) via Counter Credit.",
		type: "orders",
		time: "35m ago",
		timestamp: "Today, 03:22 PM",
		branch: "Gulshan Branch",
		read: false,
		urgent: false,
		actionUrl: "/dashboard/orders",
		actionLabel: "View Invoice",
	},
	{
		id: "NOTIF-103",
		title: "Out of Stock Warning: Yamaha YBR Brake Pads",
		description: "Stock completely depleted (0 pcs) in 3rd Branch (DHA). Walking customers requesting availability.",
		type: "stock",
		time: "1h ago",
		timestamp: "Today, 02:50 PM",
		branch: "DHA Branch",
		read: false,
		urgent: true,
		actionUrl: "/dashboard/products",
		actionLabel: "Transfer Stock",
	},
	{
		id: "NOTIF-104",
		title: "Staff Check-in: Bilal Khan (Gulshan)",
		description: "Technician Bilal Khan clocked in at 09:12 AM (On-Time) at Gulshan Branch Counter.",
		type: "attendance",
		time: "4h ago",
		timestamp: "Today, 09:12 AM",
		branch: "Gulshan Branch",
		read: true,
		urgent: false,
		actionUrl: "/dashboard/attendance/history",
		actionLabel: "Attendance Log",
	},
	{
		id: "NOTIF-105",
		title: "Bulk Price Adjustment Applied (+10%)",
		description: "Successfully updated retail and wholesale rates for 20 spare parts under Engine & Transmission.",
		type: "pricing",
		time: "Yesterday",
		timestamp: "12 Nov, 05:40 PM",
		branch: "Head Office",
		read: true,
		urgent: false,
		actionUrl: "/dashboard/products/price-updater",
		actionLabel: "Price Updater",
	},
	{
		id: "NOTIF-106",
		title: "Order Dispatched (#SA-56143)",
		description: "Large shipment of Crown CD70F Clutch Gears dispatched to Zubair Auto Works. Total: Rs. 73,438.",
		type: "orders",
		time: "Yesterday",
		timestamp: "12 Nov, 03:15 PM",
		branch: "Saddar (Main)",
		read: true,
		urgent: false,
		actionUrl: "/dashboard/orders",
		actionLabel: "Order Details",
	},
	{
		id: "NOTIF-107",
		title: "POS System Health: All Terminals Synced",
		description: "Daily automated database replication completed for 3 branches with 0 latency errors.",
		type: "system",
		time: "2 days ago",
		timestamp: "11 Nov, 11:30 PM",
		branch: "All Branches",
		read: true,
		urgent: false,
		actionUrl: "/dashboard/system-health",
		actionLabel: "System Status",
	},
];

export function NotificationsView() {
	const queryClient = useQueryClient();

	const [selectedTab, setSelectedTab] = useState<"all" | "unread" | NotificationType>("all");

	// TanStack Query for notifications
	const { data: notifData } = useQuery({
		queryKey: queryKeys.notifications.list({
			type: selectedTab !== "all" && selectedTab !== "unread" ? selectedTab : undefined,
			unread: selectedTab === "unread",
		}),
		queryFn: () =>
			fetchNotifications({
				type: selectedTab !== "all" && selectedTab !== "unread" ? selectedTab : undefined,
				unread: selectedTab === "unread",
			}),
		staleTime: 1000 * 60 * 3,
	});

	const [notifications, setNotifications] = useState<NotificationItem[]>([]);

	useEffect(() => {
		if (notifData?.data) {
			setNotifications(
				notifData.data.map((n) => ({
					id: n.id,
					title: n.title,
					description: n.description,
					type: n.type as NotificationType,
					time: n.formattedTime || "Just now",
					timestamp: n.time ? new Date(n.time).toLocaleString() : "Recent",
					branch: "Saddar (Main)",
					read: n.isRead,
					actionUrl: n.actionUrl || undefined,
					actionLabel: n.actionLabel || undefined,
					urgent: n.isUrgent,
				}))
			);
		}
	}, [notifData]);

	// Mark all as read
	const handleMarkAllAsRead = async () => {
		await markAllNotificationsRead();
		queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
		setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
	};

	// Clear all read
	const handleClearRead = async () => {
		const res = await fetch("/api/notifications?clearRead=true", { method: "DELETE" });
		if (!res.ok) return;
		queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
		setNotifications((prev) => prev.filter((n) => !n.read));
	};

	// Toggle individual read
	const handleToggleRead = async (id: string) => {
		const target = notifications.find((n) => n.id === id);
		const nextRead = target ? !target.read : true;
		const res = await fetch("/api/notifications", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ id, isRead: nextRead }),
		});
		if (!res.ok) return;
		queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
		setNotifications((prev) =>
			prev.map((n) => (n.id === id ? { ...n, read: nextRead } : n))
		);
	};

	// Delete individual notification
	const handleDelete = async (id: string) => {
		const res = await fetch(`/api/notifications?id=${encodeURIComponent(id)}`, {
			method: "DELETE",
		});
		if (!res.ok) return;
		queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
		setNotifications((prev) => prev.filter((n) => n.id !== id));
	};

	// Unread count
	const unreadCount = notifData?.unreadCount ?? notifications.filter((n) => !n.read).length;
	const stockAlerts: LiveStockAlert[] = (notifData as { stockAlerts?: LiveStockAlert[] })?.stockAlerts || [];

	const { data: reorderData } = useQuery({
		queryKey: ["reorder-list"],
		queryFn: async () => {
			const res = await fetch("/api/reorder-list");
			return res.json();
		},
		staleTime: 1000 * 30,
	});
	const reorderList: ReorderQueueItem[] = reorderData?.data || [];
	const reorderKeySet = useMemo(
		() => new Set(reorderList.map((r) => `${r.productId}:${r.branchId}`)),
		[reorderList]
	);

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
			if (res.ok && json.success) {
				queryClient.invalidateQueries({ queryKey: ["reorder-list"] });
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
		await fetch("/api/reorder-list", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ id, requestedQty: qty }),
		});
		queryClient.invalidateQueries({ queryKey: ["reorder-list"] });
	};

	const handleRemoveReorderItem = async (id: string) => {
		await fetch(`/api/reorder-list?id=${encodeURIComponent(id)}`, { method: "DELETE" });
		queryClient.invalidateQueries({ queryKey: ["reorder-list"] });
	};

	const handleCopyReorderForVendor = async () => {
		const lines = reorderList.map(
			(item, i) => `${i + 1}. ${item.productName} (${item.sku}) — Qty: ${item.requestedQty} ${item.unit} [${item.branchShortName}]`
		);
		const text = `Vendor Reorder List (${reorderList.length} items):\n` + lines.join("\n");
		await navigator.clipboard.writeText(text);
		toast.add({ title: "Copied", description: "Vendor reorder list copied for WhatsApp.", type: "success" });
	};

	// Filter notifications
	const filteredNotifications = useMemo(() => {
		return notifications.filter((n) => {
			if (selectedTab === "all") return true;
			if (selectedTab === "unread") return !n.read;
			return n.type === selectedTab;
		});
	}, [notifications, selectedTab]);

	// Render notification icon based on type
	const getTypeIcon = (type: NotificationType) => {
		switch (type) {
			case "stock":
				return <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />;
			case "orders":
				return <ShoppingBag className="size-4 text-sky-600 dark:text-sky-400" />;
			case "attendance":
				return <CalendarCheck className="size-4 text-emerald-600 dark:text-emerald-400" />;
			case "pricing":
				return <BadgeDollarSign className="size-4 text-purple-600 dark:text-purple-400" />;
			case "system":
				return <Activity className="size-4 text-blue-600 dark:text-blue-400" />;
			default:
				return <Bell className="size-4 text-muted-foreground" />;
		}
	};

	// Badge color per type
	const getTypeBadge = (type: NotificationType) => {
		switch (type) {
			case "stock":
				return (
					<Badge variant="outline" className="text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20">
						Inventory Alert
					</Badge>
				);
			case "orders":
				return (
					<Badge variant="outline" className="text-[10px] bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/20">
						Counter Order
					</Badge>
				);
			case "attendance":
				return (
					<Badge variant="outline" className="text-[10px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20">
						Staff Attendance
					</Badge>
				);
			case "pricing":
				return (
					<Badge variant="outline" className="text-[10px] bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20">
						Price Engine
					</Badge>
				);
			case "system":
				return (
					<Badge variant="outline" className="text-[10px] bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20">
						System Health
					</Badge>
				);
		}
	};

	return (
		<div className="flex flex-col gap-6 max-w-5xl mx-auto w-full pb-16">
			{/* Header */}
			<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b pb-4">
				<div>
					<div className="flex items-center gap-2.5">
						<div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
							<Bell className="size-4" />
						</div>
						<h1 className="font-heading text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
							Notifications
							{unreadCount > 0 && (
								<Badge className="bg-rose-500 text-white font-mono text-xs">
									{unreadCount} Unread
								</Badge>
							)}
						</h1>
					</div>
					<p className="text-xs text-muted-foreground mt-1">
						Live shop alerts for customer orders, critical low stock warnings, staff check-ins, and system health.
					</p>
				</div>

				{/* Top Global Actions */}
				<div className="flex flex-wrap items-center gap-2">
					<Badge variant="outline" className="gap-1.5 py-1 px-2.5 bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20">
						<AlertTriangle className="size-3.5" />
						{stockAlerts.length} Low / Minus Stock
					</Badge>
					<Button
						variant="outline"
						size="sm"
						onClick={handleMarkAllAsRead}
						disabled={unreadCount === 0}
						className="text-xs gap-1.5 h-8 cursor-pointer"
					>
						<CheckCheck className="size-3.5" />
						Mark All as Read
					</Button>
					<Button
						variant="ghost"
						size="sm"
						onClick={handleClearRead}
						className="text-xs text-muted-foreground hover:text-foreground h-8 gap-1.5 cursor-pointer"
					>
						<Trash2 className="size-3" />
						Clear Read
					</Button>
				</div>
			</div>

			{/* Filter Tabs Row */}
			<div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b">
				<button
					type="button"
					onClick={() => setSelectedTab("all")}
					className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border whitespace-nowrap ${
						selectedTab === "all"
							? "bg-primary text-primary-foreground border-primary shadow-xs font-semibold"
							: "bg-muted/40 hover:bg-muted text-muted-foreground border-transparent"
					}`}
				>
					<span>All Notifications</span>
					<span className="font-mono text-[10px] opacity-80">({notifications.length})</span>
				</button>

				<button
					type="button"
					onClick={() => setSelectedTab("unread")}
					className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border whitespace-nowrap ${
						selectedTab === "unread"
							? "bg-primary text-primary-foreground border-primary shadow-xs font-semibold"
							: "bg-muted/40 hover:bg-muted text-muted-foreground border-transparent"
					}`}
				>
					<span>Unread</span>
					{unreadCount > 0 && (
						<span className="size-2 rounded-full bg-rose-500 inline-block" />
					)}
					<span className="font-mono text-[10px] opacity-80">({unreadCount})</span>
				</button>

				<button
					type="button"
					onClick={() => setSelectedTab("stock")}
					className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border whitespace-nowrap ${
						selectedTab === "stock"
							? "bg-primary text-primary-foreground border-primary shadow-xs font-semibold"
							: "bg-muted/40 hover:bg-muted text-muted-foreground border-transparent"
					}`}
				>
					<AlertTriangle className="size-3 text-amber-500" />
					<span>Stock Alerts</span>
					<span className="font-mono text-[10px] opacity-80">({stockAlerts.length})</span>
				</button>

				<button
					type="button"
					onClick={() => setSelectedTab("orders")}
					className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border whitespace-nowrap ${
						selectedTab === "orders"
							? "bg-primary text-primary-foreground border-primary shadow-xs font-semibold"
							: "bg-muted/40 hover:bg-muted text-muted-foreground border-transparent"
					}`}
				>
					<ShoppingBag className="size-3 text-sky-500" />
					<span>Orders</span>
				</button>

				<button
					type="button"
					onClick={() => setSelectedTab("attendance")}
					className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border whitespace-nowrap ${
						selectedTab === "attendance"
							? "bg-primary text-primary-foreground border-primary shadow-xs font-semibold"
							: "bg-muted/40 hover:bg-muted text-muted-foreground border-transparent"
					}`}
				>
					<CalendarCheck className="size-3 text-emerald-500" />
					<span>Staff Check-ins</span>
				</button>

				<button
					type="button"
					onClick={() => setSelectedTab("pricing")}
					className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border whitespace-nowrap ${
						selectedTab === "pricing"
							? "bg-primary text-primary-foreground border-primary shadow-xs font-semibold"
							: "bg-muted/40 hover:bg-muted text-muted-foreground border-transparent"
					}`}
				>
					<BadgeDollarSign className="size-3 text-purple-500" />
					<span>Pricing</span>
				</button>
			</div>

			{/* Vendor Reorder Queue Panel */}
			{reorderList.length > 0 && (
				<div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
						<div>
							<h3 className="text-sm font-bold text-foreground flex items-center gap-2">
								<ShoppingCart className="size-4 text-primary" />
								Vendor Reorder List ({reorderList.length} items)
							</h3>
							<p className="text-xs text-muted-foreground">
								Adjust quantities and convert directly into an Inward Purchase Bill or copy for WhatsApp.
							</p>
						</div>
						<div className="flex flex-wrap items-center gap-2">
							<Button size="sm" variant="outline" onClick={handleCopyReorderForVendor} className="h-8 text-xs gap-1.5 cursor-pointer">
								<Copy className="size-3.5" />
								Copy for Vendor
							</Button>
							<Button
								size="sm"
								className="h-8 text-xs gap-1.5 cursor-pointer"
								render={<Link href="/dashboard/purchases?fromReorder=true" />}
								nativeButton={false}
							>
								<ShoppingCart className="size-3.5" />
								Create Purchase Bill
							</Button>
						</div>
					</div>
					<div className="grid grid-cols-1 md:grid-cols-2 gap-2">
						{reorderList.map((r) => (
							<div key={r.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-card text-xs">
								<div className="min-w-0 flex-1">
									<div className="font-semibold truncate">{r.productName}</div>
									<div className="text-[11px] text-muted-foreground flex items-center gap-2">
										<span>{r.branchShortName}</span>
										<span>•</span>
										<span className={r.currentBranchStock <= 0 ? "text-rose-600 font-bold" : "text-amber-600 font-semibold"}>
											Stock: {r.currentBranchStock} {r.unit}
										</span>
										<span>•</span>
										<span>Est. Rs. {r.costPrice.toLocaleString()}</span>
									</div>
								</div>
								<div className="flex items-center gap-1.5 shrink-0">
									<Input
										type="number"
										min={1}
										defaultValue={r.requestedQty}
										onBlur={(e) => handleUpdateReorderQty(r.id, Number(e.target.value) || 1)}
										className="w-16 h-7 text-xs text-center font-mono"
									/>
									<button
										type="button"
										onClick={() => handleRemoveReorderItem(r.id)}
										className="p-1 text-muted-foreground hover:text-rose-600 cursor-pointer"
										title="Remove from Reorder List"
									>
										<Trash2 className="size-3.5" />
									</button>
								</div>
							</div>
						))}
					</div>
				</div>
			)}

			{/* Notifications List */}
			<div className="flex flex-col gap-2.5">
				{selectedTab === "stock" ? (
					stockAlerts.length > 0 ? (
						stockAlerts.map((sa) => {
							const isMinus = sa.stockQuantity <= 0;
							const alreadyQueued = reorderKeySet.has(`${sa.productId}:${sa.branchId}`);
							return (
								<div
									key={sa.id}
									className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
										isMinus
											? "bg-rose-500/5 border-rose-500/30"
											: "bg-amber-500/5 border-amber-500/25"
									}`}
								>
									<div className="flex items-start gap-3 min-w-0 flex-1">
										<div className={`size-9 rounded-lg flex items-center justify-center shrink-0 ${isMinus ? "bg-rose-500/15 text-rose-600" : "bg-amber-500/15 text-amber-600"}`}>
											<AlertTriangle className="size-4" />
										</div>
										<div className="min-w-0 space-y-1">
											<div className="flex flex-wrap items-center gap-2">
												<Badge variant={isMinus ? "destructive" : "outline"} className="text-[10px]">
													{isMinus ? (sa.stockQuantity < 0 ? "Minus Stock" : "Out of Stock") : "Low Stock"}
												</Badge>
												<span className="text-[11px] text-muted-foreground flex items-center gap-1">
													<Store className="size-3" />
													{sa.branchShortName || sa.branchName}
												</span>
												<span className="font-mono text-[10px] text-muted-foreground">{sa.sku}</span>
											</div>
											<h4 className="text-sm font-semibold text-foreground truncate">{sa.productName}</h4>
											<p className="text-xs text-muted-foreground">
												Current Stock: <strong className={isMinus ? "text-rose-600" : "text-amber-600"}>{sa.stockQuantity} {sa.unit}</strong> • Threshold: {sa.lowStockThreshold} • Cost: Rs. {sa.costPrice.toLocaleString()}
											</p>
										</div>
									</div>
									<div className="flex items-center gap-2 shrink-0">
										<Button
											size="sm"
											variant={alreadyQueued ? "outline" : "default"}
											onClick={() => handleAddToReorder(sa)}
											className="h-8 text-xs gap-1.5 cursor-pointer"
										>
											{alreadyQueued ? <Check className="size-3.5 text-emerald-600" /> : <Plus className="size-3.5" />}
											{alreadyQueued ? "Queued" : "Add to Reorder"}
										</Button>
									</div>
								</div>
							);
						})
					) : (
						<div className="rounded-xl border border-dashed bg-card/40 p-12 text-center flex flex-col items-center justify-center gap-3">
							<PackageCheck className="size-8 text-emerald-600" />
							<p className="text-sm font-semibold">All branches have healthy stock!</p>
						</div>
					)
				) : filteredNotifications.length > 0 ? (
					filteredNotifications.map((item) => (
						<div
							key={item.id}
							className={`rounded-xl border p-4 transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
								item.read
									? "bg-card/40 border-border hover:bg-card/80 opacity-90"
									: "bg-card border-primary/20 shadow-xs ring-1 ring-primary/10"
							}`}
						>
							{/* Left content: Icon, Badges, Title, Desc */}
							<div className="flex items-start gap-3.5 flex-1 min-w-0">
								{/* Type Icon Container */}
								<div
									className={`size-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
										item.urgent
											? "bg-rose-500/10 text-rose-600 border border-rose-500/20"
											: "bg-muted/60 border"
									}`}
								>
									{getTypeIcon(item.type)}
								</div>

								{/* Main text */}
								<div className="space-y-1 flex-1 min-w-0">
									<div className="flex flex-wrap items-center gap-2">
										{!item.read && (
											<span className="size-2 rounded-full bg-primary inline-block shrink-0" />
										)}
										{getTypeBadge(item.type)}
										{item.branch && (
											<span className="text-[10px] text-muted-foreground flex items-center gap-1">
												<Store className="size-3" />
												{item.branch}
											</span>
										)}
										<span className="text-[10px] text-muted-foreground/70 font-mono">
											• {item.time}
										</span>
									</div>

									<h4
										className={`text-sm leading-snug ${
											item.read
												? "font-medium text-foreground"
												: "font-semibold text-foreground"
										}`}
									>
										{item.title}
									</h4>
									<p className="text-xs text-muted-foreground leading-relaxed">
										{item.description}
									</p>
								</div>
							</div>

							{/* Right: Actions */}
							<div className="flex items-center gap-2 self-end sm:self-center shrink-0 pt-2 sm:pt-0">
								{/* Destination Link Button */}
								{item.actionUrl &&
									(/^\/(?!\/|\\)/.test(item.actionUrl) || item.actionUrl.startsWith("https://")) && (
									<Button
										size="sm"
										variant={item.read ? "outline" : "default"}
										className="h-7 text-xs gap-1.5 cursor-pointer font-medium"
										render={<Link href={item.actionUrl} />}
										nativeButton={false}
									>
										<span>{item.actionLabel || "View"}</span>
										<ArrowRight className="size-3" />
									</Button>
								)}

								{/* Toggle Read */}
								<button
									type="button"
									onClick={() => handleToggleRead(item.id)}
									title={item.read ? "Mark as unread" : "Mark as read"}
									className="p-1.5 text-muted-foreground hover:text-foreground rounded-md hover:bg-muted transition-colors cursor-pointer"
								>
									{item.read ? (
										<span className="size-3.5 rounded-full border border-muted-foreground/50 inline-block" />
									) : (
										<Check className="size-3.5 text-primary stroke-[3]" />
									)}
								</button>

								{/* Delete single notification */}
								<button
									type="button"
									onClick={() => handleDelete(item.id)}
									title="Dismiss notification"
									className="p-1.5 text-muted-foreground hover:text-rose-600 rounded-md hover:bg-muted transition-colors cursor-pointer"
								>
									<Trash2 className="size-3.5" />
								</button>
							</div>
						</div>
					))
				) : (
					/* Empty State */
					<div className="rounded-xl border border-dashed bg-card/40 p-12 text-center flex flex-col items-center justify-center gap-3">
						<div className="size-12 rounded-full bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
							<PackageCheck className="size-6" />
						</div>
						<div className="space-y-1">
							<h3 className="font-heading text-base font-semibold text-foreground">
								All Caught Up!
							</h3>
							<p className="text-xs text-muted-foreground max-w-sm">
								No notifications match this filter. When low stock warnings, new counter sales, or staff updates occur, they will appear here in real-time.
							</p>
						</div>
						<Button
							variant="outline"
							size="sm"
							onClick={() => setSelectedTab("all")}
							className="mt-2 text-xs"
						>
							View All Categories
						</Button>
					</div>
				)}
			</div>
		</div>
	);
}

