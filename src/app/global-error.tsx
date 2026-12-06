"use client";

export default function GlobalError({
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	return (
		<html lang="en">
			<body className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
				<div className="max-w-md w-full rounded-2xl border p-6 text-center space-y-4">
					<h2 className="text-lg font-bold">Application Error</h2>
					<p className="text-xs text-muted-foreground">
						A critical error occurred. Please reload the page.
					</p>
					<button
						type="button"
						onClick={reset}
						className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
					>
						Reload
					</button>
				</div>
			</body>
		</html>
	);
}
