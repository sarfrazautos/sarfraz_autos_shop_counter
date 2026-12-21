"use client";

import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import {
	Boxes,
	Receipt,
	BadgeDollarSign,
	ArrowRight,
	Activity,
} from "lucide-react";

interface LiveNotifRow {
	id: string;
	title: string;
	type?: string;
	time?: string;
}

export function SupportActivity({
	className,
	...props
}: ComponentProps<typeof Card>) {
	const { data, isLoading } = useQuery({
		queryKey: queryKeys.notifications.list({ page: 1 }),
		queryFn: async () => {
			const res = await fetch("/api/notifications?page=1");
			if (!res.ok) return { data: [] as LiveNotifRow[] };
			return res.json();
		},
		staleTime: 1000 * 60,
	});

	const items: LiveNotifRow[] = Array.isArray(data?.data) ? data.data.slice(0, 4) : [];

	const getMeta = (type?: string) => {
		if (type === "inventory" || type === "stock") {
			return { icon: <Boxes className="size-3.5 text-sky-600" />, bg: "bg-sky-500/10" };
		}
		if (type === "orders") {
			return { icon: <Receipt className="size-3.5 text-emerald-600" />, bg: "bg-emerald-500/10" };
		}
		return { icon: <BadgeDollarSign className="size-3.5 text-amber-600" />, bg: "bg-amber-500/10" };
	};

	return (
		<Card
			className={cn("shadow-none md:col-span-2 lg:col-span-4 dark:ring-0", className)}
			{...props}
		>
			<CardHeader className="flex flex-row items-center justify-between pb-3 space-y-0">
				<div className="space-y-1">
					<CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
						<Activity className="size-4 text-primary" />
						Counter & Inventory Live Activity
					</CardTitle>
					<CardDescription className="text-xs">
						Latest real events recorded in your shop database.
					</CardDescription>
				</div>
				<Button
					variant="ghost"
					size="xs"
					render={<Link href="/dashboard/notifications" />}
					nativeButton={false}
					className="text-xs text-primary hover:text-primary/80 gap-1 cursor-pointer"
				>
					<span>View Activity Log</span>
					<ArrowRight className="size-3" />
				</Button>
			</CardHeader>
			<CardContent className="pt-1">
				{isLoading ? (
					<div className="text-xs text-muted-foreground py-6 text-center">
						Loading recent activity...
					</div>
				) : items.length === 0 ? (
					<div className="text-xs text-muted-foreground py-6 text-center">
						No recent activity recorded yet.
					</div>
				) : (
					<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
						{items.map((item) => {
							const meta = getMeta(item.type);
							return (
								<div
									key={item.id}
									className="p-3 rounded-xl border bg-muted/20 flex flex-col justify-between gap-2.5 hover:bg-muted/40 transition-colors"
								>
									<div className="flex items-start gap-2.5">
										<div
											className={cn(
												"size-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5",
												meta.bg
											)}
										>
											{meta.icon}
										</div>
										<p className="text-xs font-semibold text-foreground leading-snug line-clamp-2">
											{item.title}
										</p>
									</div>
									<span className="text-[10px] text-muted-foreground font-mono self-end">
										{item.time || "Recent"}
									</span>
								</div>
							);
						})}
					</div>
				)}
			</CardContent>
		</Card>
	);
}
