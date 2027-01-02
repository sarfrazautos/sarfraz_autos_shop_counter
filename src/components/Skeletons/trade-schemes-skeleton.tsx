import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";

export function TradeSchemeCardSkeleton() {
	return (
		<Card className="p-5">
			<Skeleton className="h-5 w-24" />
			<Skeleton className="h-10 w-4/5" />
			<Skeleton className="h-16 w-full" />
			<Skeleton className="h-12 w-full" />
			<Skeleton className="h-8 w-36" />
		</Card>
	);
}

export function TradeSchemesCardsSkeleton({ count = 6 }: { count?: number }) {
	return (
		<div className="space-y-4" role="status" aria-label="Loading schemes">
			<Skeleton className="h-6 w-36" />
			<div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-4">
				{Array.from({ length: count }, (_, index) => <TradeSchemeCardSkeleton key={index} />)}
			</div>
		</div>
	);
}

export function TradeSchemesSkeleton() {
	return (
		<div className="@container w-full space-y-5">
			<Skeleton className="h-12 w-60" />
			<Skeleton className="h-17 w-full" />
			<TradeSchemesCardsSkeleton />
		</div>
	);
}
