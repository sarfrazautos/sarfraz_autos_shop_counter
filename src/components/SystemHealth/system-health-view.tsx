"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, RefreshCw } from "lucide-react";
import { queryKeys } from "@/lib/query-keys";
import { fetchSystemHealth } from "@/lib/api/system-health/system-health-api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StorageMetricsCards } from "./storage-metrics";

export function SystemHealthView() {
	const { data, refetch, isLoading, isFetching, isError } = useQuery({
		queryKey: queryKeys.systemHealth.all,
		queryFn: () => fetchSystemHealth(),
		staleTime: 120_000,
	});
	const health = data?.success ? data.data : undefined;

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-6">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
						<Activity className="size-6" />
					</div>
					<div>
						<h1 className="text-2xl font-semibold tracking-tight">System health</h1>
						{health?.timestamp && (
							<p className="text-sm text-muted-foreground">
								Last checked <time dateTime={health.timestamp}>
									{new Date(health.timestamp).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
								</time>
							</p>
						)}
					</div>
				</div>
				<Button variant="outline" disabled={isFetching} onClick={() => refetch()}>
					<RefreshCw className={isFetching ? "animate-spin" : ""} />
					{isFetching ? "Checking..." : "Refresh"}
				</Button>
			</header>
			{isLoading ? (
				<div role="status" className="grid gap-4 @3xl:grid-cols-2">
					<span className="sr-only">Checking system health</span>
					<Skeleton className="h-60 rounded-xl" />
					<Skeleton className="h-60 rounded-xl" />
					<Skeleton className="h-32 rounded-xl @3xl:col-span-2" />
				</div>
			) : (isError || !health) && (
				<p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
					Could not check system health. {health && "Showing the last successful check."} Try refreshing.
				</p>
			)}
			{health && <StorageMetricsCards health={health} />}
		</div>
	);
}
