import Link from "next/link";

export default function NotFound() {
	return (
		<div className="min-h-[60vh] flex items-center justify-center p-6">
			<div className="max-w-md w-full rounded-2xl border bg-card p-6 text-center space-y-3 shadow-sm">
				<h2 className="font-heading font-bold text-lg text-foreground">Page Not Found</h2>
				<p className="text-xs text-muted-foreground">
					The requested page could not be found.
				</p>
				<Link
					href="/dashboard"
					className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold"
				>
					Back to Dashboard
				</Link>
			</div>
		</div>
	);
}
