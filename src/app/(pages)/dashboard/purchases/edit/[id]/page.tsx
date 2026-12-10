import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { PurchaseEntryForm } from "@/components/Purchases/purchase-entry-form";

export function generateStaticParams() {
	return [{ id: "PUR-SAMPLE" }];
}

async function PurchaseEditContent({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	return (
		<AppShell pathname="/dashboard/purchases">
			<PurchaseEntryForm editPurchaseId={id} />
		</AppShell>
	);
}

export default function PurchaseEditPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	return (
		<Suspense
			fallback={
				<div className="p-12 text-center text-xs text-muted-foreground">
					Loading purchase edit form...
				</div>
			}
		>
			<PurchaseEditContent params={params} />
		</Suspense>
	);
}
