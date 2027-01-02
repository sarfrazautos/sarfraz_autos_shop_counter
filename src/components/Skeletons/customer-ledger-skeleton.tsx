import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";

export function CustomerLedgerSkeleton() {
	return (
		<div role="status" aria-label="Loading customer ledger" className="w-full space-y-5">
			<div className="flex flex-wrap justify-between gap-3">
				<Skeleton className="h-11 w-56" />
				<Skeleton className="h-10 w-48" />
			</div>
			<Skeleton className="h-17 w-full" />
			<Card className="p-5">
				<Skeleton className="h-12 w-1/2" />
				<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
					{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16" />)}
				</div>
			</Card>
			<Card className="p-4">
				<Skeleton className="h-9 w-40" />
				{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}
			</Card>
		</div>
	);
}
