"use client";

import { Skeleton } from "@/components/ui/skeleton";

export function TopSellingSkeleton() {
	return <div role="status" aria-label="Loading sales" className="space-y-5">
		<Skeleton className="h-56 w-full rounded-xl" />
		<Skeleton className="h-9 w-64 max-w-full" />
		<div className="space-y-4 rounded-xl border p-4">
			{Array.from({length:7},(_,i)=><Skeleton key={i} className="h-11 w-full" />)}
		</div>
	</div>;
}
