"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default function AppError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	useEffect(() => {
		console.error("Application error boundary caught:", error);
	}, [error]);

	return (
		<div className="min-h-[60vh] flex items-center justify-center p-6">
			<div className="max-w-md w-full rounded-2xl border bg-card p-6 text-center space-y-4 shadow-sm">
				<div className="size-12 rounded-xl bg-rose-500/10 text-rose-600 flex items-center justify-center mx-auto">
					<AlertTriangle className="size-6" />
				</div>
				<div className="space-y-1">
					<h2 className="font-heading font-bold text-lg text-foreground">
						Something went wrong
					</h2>
					<p className="text-xs text-muted-foreground">
						An unexpected error occurred while loading this page. Your data has not been modified.
					</p>
				</div>
				<Button type="button" onClick={reset} size="sm" className="gap-2 cursor-pointer">
					<RefreshCw className="size-3.5" />
					Try Again
				</Button>
			</div>
		</div>
	);
}
